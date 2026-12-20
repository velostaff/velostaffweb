const json = (data, status = 200) => Response.json(data, { status, headers: { 'cache-control': 'no-store' } });
const fail = (message, status = 400) => json({ error: message }, status);

function clean(value, length = 300) { return String(value ?? '').trim().slice(0, length); }
function validUrl(value) { try { const url = new URL(value); return /^https?:$/.test(url.protocol) ? url.href : ''; } catch { return ''; } }
function initialState() { return { plugins: [], layout: { mac: [], windows: [] }, settings: { siteName: 'VELO STAFF', discordUrl: 'https://discord.gg/Yx5VaqPtFq', tagline: '', announcement: '' }, emergency: { enabled: false, plugins: [] }, requests: [], sessions: [], moderators: [], adminAccount: null, analytics: { presence: {}, pageViews: [], daily: {}, bucketMigrated: false }, updatedAt: new Date().toISOString() }; }
async function database(env) {
  if (!env.VELO_DB) throw new Error('VELO_DB D1 binding is not configured');
  await env.VELO_DB.exec('CREATE TABLE IF NOT EXISTS velostaff_state (id TEXT PRIMARY KEY, data TEXT NOT NULL); CREATE TABLE IF NOT EXISTS velostaff_visitors (visitor_id TEXT PRIMARY KEY, last_seen INTEGER NOT NULL); CREATE TABLE IF NOT EXISTS velostaff_pageviews (id INTEGER PRIMARY KEY AUTOINCREMENT, visited_at INTEGER NOT NULL); CREATE INDEX IF NOT EXISTS idx_velostaff_visitors_seen ON velostaff_visitors(last_seen); CREATE INDEX IF NOT EXISTS idx_velostaff_pageviews_at ON velostaff_pageviews(visited_at);');
  return env.VELO_DB;
}
// Reject concurrent changes instead of replacing a newer state document.
const originals = new WeakMap();
async function persist(db, doc) {
  const next = JSON.stringify(doc), original = originals.get(doc);
  const statement = original === undefined
    ? db.prepare('INSERT OR IGNORE INTO velostaff_state (id,data) VALUES (?,?)').bind('main',next)
    : db.prepare('UPDATE velostaff_state SET data = ? WHERE id = ? AND data = ?').bind(next,'main',original);
  const result = await statement.run();
  if (result.meta?.changes !== 1) throw Object.assign(Error('Data changed. Refresh and retry.'),{status:409});
  originals.set(doc,next);
}
async function stateDoc(db) {
  const row = await db.prepare('SELECT data FROM velostaff_state WHERE id = ?').bind('main').first();
  if (row) {
    const raw = JSON.parse(row.data);
    if (!Array.isArray(raw?.plugins)) throw Error('Invalid catalog state');
    const doc = {...initialState(),...raw};
    originals.set(doc,row.data);
    return doc;
  }
  const doc = initialState(); await persist(db, doc); return doc;
}
function publicState(doc) { return { plugins: (doc.emergency?.enabled ? doc.emergency.plugins : doc.plugins).map(publicPlugin), layout: doc.layout || { mac: [], windows: [] }, settings: doc.settings || {}, emergency: !!doc.emergency?.enabled }; }
function dateKey(value) { return new Date(value).toISOString().slice(0, 10); }
function analyticsSeries(analytics, period) {
  const now = new Date(), sumDays = (start, days) => {
    let value = 0;
    for (let offset = 0; offset < days; offset++) { const day = new Date(start); day.setUTCDate(day.getUTCDate() + offset); value += analytics.daily[dateKey(day)] || 0; }
    return value;
  };
  if (period === 'week') return Array.from({ length: 12 }, (_, index) => { const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - (11 - index) * 7 - 6)); return { label: start.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', timeZone: 'UTC' }), value: sumDays(start, 7) }; });
  if (period === 'month') return Array.from({ length: 12 }, (_, index) => { const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - (11 - index), 1)), end = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 1)); return { label: start.toLocaleDateString('en-GB', { month: 'short', timeZone: 'UTC' }), value: sumDays(start, Math.round((end - start) / 86400000)) }; });
  if (period === 'year') return Array.from({ length: 5 }, (_, index) => { const year = now.getUTCFullYear() - (4 - index), start = new Date(Date.UTC(year, 0, 1)), end = new Date(Date.UTC(year + 1, 0, 1)); return { label: String(year), value: sumDays(start, Math.round((end - start) / 86400000)) }; });
  return Array.from({ length: 30 }, (_, index) => { const day = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - (29 - index))); return { label: String(day.getUTCDate()), value: analytics.daily[dateKey(day)] || 0 }; });
}
async function analyticsSummary(db, period = 'day') {
  const now = Date.now(), activeSince = now - 90 * 1000, historySince = Date.UTC(new Date().getUTCFullYear() - 4, 0, 1);
  await db.prepare('DELETE FROM velostaff_visitors WHERE last_seen < ?').bind(activeSince).run();
  const [liveRow, viewRows] = await Promise.all([
    db.prepare('SELECT COUNT(*) AS total FROM velostaff_visitors WHERE last_seen >= ?').bind(activeSince).first(),
    db.prepare("SELECT date(visited_at / 1000, 'unixepoch') AS day, COUNT(*) AS views, SUM(CASE WHEN visited_at >= ? THEN 1 ELSE 0 END) AS recent FROM velostaff_pageviews WHERE visited_at >= ? GROUP BY day").bind(now-86400000,historySince).all()
  ]);
  const visits = viewRows.results || [], analytics = { daily: {} };
  for (const visit of visits) analytics.daily[visit.day] = visit.views;
  const recentDays = analyticsSeries(analytics, 'day'), series = analyticsSeries(analytics, period);
  return { liveVisitors: Number(liveRow?.total || 0), pageViews24h: visits.reduce((sum,item)=>sum+item.recent,0), views30d: recentDays.reduce((sum, item) => sum + item.value, 0), period, series };
}
async function passwordRecord(password) {
  const salt = crypto.randomUUID();
  const bytes = new TextEncoder().encode(`${salt}:${password}`);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return { salt, hash: [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('') };
}
async function passwordMatches(password, account) {
  if (!account?.salt || !account?.hash) return false;
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${account.salt}:${password}`));
  const candidate = [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
  return candidate === account.hash;
}
function createSession(doc, role, username) {
  const value = `${crypto.randomUUID()}${crypto.randomUUID()}`, now = Date.now();
  const active = (doc.sessions || []).filter(session => session?.expiresAt > now);
  active.push({ value, role, username, expiresAt: now + 1000 * 60 * 60 * 12 }); doc.sessions = active.slice(-20); return value;
}
function authorised(request, doc) {
  const value = (request.headers.get('authorization') || '').replace(/^Bearer\s+/i, ''), now = Date.now();
  doc.sessions = (doc.sessions || []).filter(session => session?.expiresAt > now);
  return value ? doc.sessions.find(session => session.value === value) || null : null;
}
async function body(request) { try { return await request.json(); } catch { return {}; } }
function normalPlugin(data, old = {}) {
  const platform = key => {
    const before = old.platforms?.[key] || {}, value = data.platforms?.[key];
    if (!value) return before;
    const url = String(value.url ?? before.url ?? '').trim();
    const alternatives = value.alternatives ?? before.alternatives ?? [];
    if ((url && !validUrl(url)) || !Array.isArray(alternatives) || alternatives.some(link=>!validUrl(link)) || (before.url && !url))
      throw Object.assign(Error('Check all download links before saving.'),{status:400});
    const result = {...before,url,alternatives};
    if (value.fileName !== undefined) result.fileName = clean(value.fileName,220).split(/[\\/]/).pop();
    return result;
  };
  const mac = platform('mac'), windows = platform('windows');
  if (!clean(data.title, 120)) throw new Error('Plugin name is required');
  if (!mac.url && !windows.url) throw new Error('At least one download link is required');
  return { ...old, id: old.id || crypto.randomUUID(), title: clean(data.title, 120), version: clean(data.version || '1.0', 40), description: clean(data.description ?? old.description, 1200), category: clean(data.category || old.category || 'General', 80), platformCategories: { mac: clean(data.platformCategories?.mac || old.platformCategories?.mac || data.category || 'General', 80), windows: clean(data.platformCategories?.windows || old.platformCategories?.windows || data.category || 'General', 80) }, platforms: { ...old.platforms, mac, windows }, updatedAt: new Date().toISOString() };
}
function pluginCategory(plugin, os) { return clean(plugin.platformCategories?.[os] || plugin.category || 'General', 80) || 'General'; }
function normalizeLayout(doc) {
  const before = JSON.stringify(doc.layout || null);
  doc.layout ??= { mac: [], windows: [] };
  for (const os of ['mac', 'windows']) {
    const plugins = (doc.plugins || []).filter(plugin => plugin.platforms?.[os]?.url);
    const groups = new Map();
    for (const plugin of plugins) { const name = pluginCategory(plugin, os); if (!groups.has(name)) groups.set(name, []); groups.get(name).push(plugin.id); }
    const source = Array.isArray(doc.layout[os]) ? doc.layout[os] : [], usedCategories = new Set(), result = [];
    const makeCategory = (entry, name) => {
      const wanted = groups.get(name) || [], valid = new Set(wanted), seen = new Set(), items = [];
      for (const item of Array.isArray(entry?.items) ? entry.items : []) {
        if (item?.type === 'spacer' && typeof item.id === 'string' && !seen.has(item.id)) { seen.add(item.id); items.push({ type: 'spacer', id: item.id }); }
        if (item?.type === 'plugin' && valid.has(item.id) && !seen.has(`plugin:${item.id}`)) { seen.add(`plugin:${item.id}`); items.push({ type: 'plugin', id: item.id }); }
      }
      for (const id of wanted) if (!seen.has(`plugin:${id}`)) items.push({ type: 'plugin', id });
      return { type: 'category', id: typeof entry?.id === 'string' ? entry.id : crypto.randomUUID(), name, items };
    };
    for (const entry of source) {
      if (entry?.type === 'spacer' && typeof entry.id === 'string') { result.push({ type: 'spacer', id: entry.id }); continue; }
      if (entry?.type === 'category' && clean(entry.name, 80) && !usedCategories.has(entry.name)) { usedCategories.add(entry.name); result.push(makeCategory(entry, entry.name)); }
    }
    for (const [name] of groups) if (!usedCategories.has(name)) result.push(makeCategory(null, name));
    doc.layout[os] = result;
  }
  return before !== JSON.stringify(doc.layout);
}
function applyLayoutOrder(doc, proposed) {
  normalizeLayout(doc);
  for (const os of ['mac', 'windows']) {
    const current = doc.layout[os], byId = new Map(current.map(item => [item.id, item])), seen = new Set(), ordered = [];
    for (const raw of Array.isArray(proposed?.[os]) ? proposed[os] : []) {
      const entry = byId.get(raw?.id); if (!entry || seen.has(entry.id)) continue; seen.add(entry.id);
      if (entry.type === 'category') {
        const childById = new Map(entry.items.map(item => [item.id, item])), childSeen = new Set(), items = [];
        for (const childRaw of Array.isArray(raw.items) ? raw.items : []) { const child = childById.get(childRaw?.id); if (child && !childSeen.has(child.id)) { childSeen.add(child.id); items.push(child); } }
        for (const child of entry.items) if (!childSeen.has(child.id)) items.push(child);
        ordered.push({ ...entry, items });
      } else ordered.push(entry);
    }
    for (const entry of current) if (!seen.has(entry.id)) ordered.push(entry);
    doc.layout[os] = ordered;
  }
  normalizeLayout(doc);
}
function emergencyPlugin(data) {
  const platform = key => {
    const value = data.platforms?.[key] || {};
    return { url: validUrl(value.url || ''), alternatives: (value.alternatives || []).map(validUrl).filter(Boolean) };
  };
  const mac = platform('mac'), windows = platform('windows');
  if (!clean(data.title, 120)) throw new Error('Plugin name is required');
  if (!mac.url && !windows.url) throw new Error('At least one download link is required');
  return { id: crypto.randomUUID(), title: clean(data.title, 120), version: clean(data.version || '1.0', 40), description: clean(data.description, 1200), platforms: { mac, windows }, createdAt: new Date().toISOString() };
}

// A move changes only a platform's folder. File locations never enter this endpoint.
async function catalogRevision(doc) {
  const bytes = new TextEncoder().encode(JSON.stringify([doc.plugins, doc.layout]));
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(hash), x=>x.toString(16).padStart(2,'0')).join('');
}
function publicPlugin(plugin) {
  const platforms = {...plugin.platforms};
  for (const os of ['windows','mac']) if (platforms[os]?.fileName) {
    platforms[os] = {...platforms[os]};
    delete platforms[os].fileName;
  }
  return {...plugin, platforms};
}
function moderators(doc) {
  return (doc.moderators || []).map(({id,username,createdAt,updatedAt})=>({id,username,createdAt,updatedAt}));
}
async function organize(db, doc, data) {
  const version = await catalogRevision(doc);
  if (data.revision !== version) return fail('The library changed. Refresh before organizing.',409);
  const byId = new Map(doc.plugins.map(p=>[p.id,p]));
  if (data.undo === true) {
    const snapshot = doc.folderUndo;
    if (!snapshot || version !== snapshot.revision) return fail('Library changed since the last move.',409);
    for (const row of snapshot.categories) {
      const p = byId.get(row.id);
      if (row.platformCategories === undefined) delete p.platformCategories;
      else p.platformCategories = row.platformCategories;
    }
    doc.layout = snapshot.layout;
    delete doc.folderUndo;
  } else {
    const {moves} = data;
    if (!Array.isArray(moves) || !moves.length || moves.length > doc.plugins.length * 2) return fail('Choose at least one move.');
    const seen = new Set(), categories = new Map();
    const layout = structuredClone(doc.layout);
    for (const move of moves) {
      const plugin = byId.get(move?.id), os = move?.os, name = clean(move?.to,80);
      if (!plugin || !['windows','mac'].includes(os) || !plugin.platforms?.[os]?.url ||
          !name || name !== move.to || /[\x00-\x1f]/.test(name) || seen.has(os+':'+plugin.id)) return fail('Invalid folder move.');
      if (pluginCategory(plugin,os) !== move.from) return fail('The folder changed. Refresh the library.',409);
      seen.add(os+':'+plugin.id);
      if (!categories.has(plugin.id)) categories.set(plugin.id,{id:plugin.id,platformCategories:plugin.platformCategories});
      plugin.platformCategories = {...plugin.platformCategories,[os]:name};
    }
    normalizeLayout(doc);
    doc.folderUndo = {categories:[...categories.values()],layout,revision:await catalogRevision(doc)};
  }
  doc.updatedAt = new Date().toISOString();
  await persist(db,doc);
  return json({plugins:doc.plugins,layout:doc.layout,revision:await catalogRevision(doc),canUndo:!!doc.folderUndo});
}

// Only these public product directories can be fetched. No user data is sent.
const directories = [
  ['Boris FX','https://borisfx.com/products/compare-products/'],
  ['Video Copilot','https://www.videocopilot.net/products/'],
  ['Plugin Everything','https://www.plugineverything.com/products'],
  ['Maxon','https://www.maxon.net/en/red-giant'],
  ['Autokroma','https://www.autokroma.com/Download'],
  ['RE:Vision FX','https://revisionfx.com/products/effections/']
];
async function directory([publisher,url]) {
  const response = await fetch(url,{redirect:'error',signal:AbortSignal.timeout(5500),cf:{cacheTtl:86400}});
  if (!response.ok || !response.headers.get('content-type')?.includes('text/html')) throw Error('Unavailable');
  const reader=response.body.getReader(), decoder=new TextDecoder();
  let html='';
  try {
    while (html.length<500000) {
      const {value,done}=await reader.read();
      if(done)break;
      html+=decoder.decode(value,{stream:true});
    }
  } finally {await reader.cancel()}
  const names = new Set();
  for (const match of html.matchAll(/<(h[1-5]|a)\b[^>]{0,600}>([\s\S]{1,180}?)<\/\1>/gi)) {
    const name=match[2].replace(/<[^>]+>/g,' ').replace(/\s+/g,' ').trim();
    if (/^[A-Za-z][a-zA-Z \-:0-9.]{4,44}$/.test(name) && !/home|download|support|sign |contact|learn|trial|privacy|about|pricing|products|license|terms|cookie|menu|blog|login|store|tutorial|training|service|tools|plug-ins|plugins|premiere pro|after effects|account/i.test(name)) names.add(name);
  }
  if (!names.size) throw Error('Empty directory');
  return {publisher,url,names:[...names].slice(0,120)};
}

export async function onRequest(context) {
  const { request, env, params } = context;
  const method = request.method.toUpperCase(), part = Array.isArray(params.path) ? params.path.join('/') : (params.path || ''), path = '/' + part;
  try {
    const db = await database(env);


    if (method === 'POST' && path === '/track') {
      const data = await body(request), visitorId = clean(data.visitorId, 80);
      if (!/^[a-z0-9-]{16,80}$/i.test(visitorId)) return fail('Invalid visitor');
      const now = Date.now();
      await db.prepare('INSERT INTO velostaff_visitors (visitor_id, last_seen) VALUES (?, ?) ON CONFLICT(visitor_id) DO UPDATE SET last_seen = excluded.last_seen').bind(visitorId, now).run();
      if (data.event === 'pageview') await db.prepare('INSERT INTO velostaff_pageviews (visited_at) VALUES (?)').bind(now).run();
      return json({ ok: true });
    }
    const doc = await stateDoc(db);
    if (method === 'GET' && path === '/state') return json(publicState(doc));
    if (method === 'POST' && path === '/login') {
      const data = await body(request);
      const username = clean(data.username, 60);
      const adminLogin = username.toLowerCase() === 'admin' && (!!env.ADMIN_PASSWORD && data.password === env.ADMIN_PASSWORD || await passwordMatches(data.password, doc.adminAccount));
      const moderator = !adminLogin && (doc.moderators || []).find(item => item.username.toLowerCase() === username.toLowerCase());
      const moderatorLogin = moderator && await passwordMatches(data.password, moderator);
      if (!adminLogin && !moderatorLogin) return fail('Invalid credentials', 401);
      const role = adminLogin ? 'admin' : 'moderator', name = adminLogin ? 'Admin' : moderator.username;
      const loginToken = createSession(doc, role, name); await persist(db, doc); return json({ token: loginToken, role, name });
    }
    if (method === 'POST' && path === '/requests') {
      const data = await body(request), pluginName = clean(data.pluginName, 100), platform = clean(data.platform, 10).toLowerCase();
      if (!pluginName || !['mac', 'windows'].includes(platform)) return fail('Plugin name and platform are required');
      doc.requests.unshift({ id: crypto.randomUUID(), pluginName, platform, email: clean(data.email, 180), name: clean(data.name, 80), message: clean(data.message, 1200), notify: !!data.notify, createdAt: new Date().toISOString() });
      doc.updatedAt = new Date().toISOString(); await persist(db, doc); return json({ ok: true }, 201);
    }
    const actor = authorised(request, doc);
    if (!actor) return fail('Sign in required', 401);
    const isAdmin = actor.role === 'admin';
    if (method==='POST' && path==='/logout') {
      doc.sessions=doc.sessions.filter(session=>session!==actor);
      await persist(db,doc);return json({ok:true});
    }
    if (method==='GET' && path==='/admin/publishers') {
      if(!isAdmin) return fail('Admin permission required',403);
      const results=await Promise.allSettled(directories.map(directory));
      return json({sources:results.filter(x=>x.status==='fulfilled').map(x=>x.value),total:results.length});
    }
    if (method==='POST' && path==='/admin/organize') {
      if (!isAdmin) return fail('Admin permission required',403);
      return await organize(db,doc,await body(request));
    }
    if (method==='GET' && path==='/admin/bootstrap') {
      if (normalizeLayout(doc)) await persist(db,doc);
      const revision=await catalogRevision(doc);
      return json({plugins:doc.plugins, layout:doc.layout, settings:isAdmin?doc.settings:{},
        emergency:isAdmin?doc.emergency:{enabled:doc.emergency.enabled,plugins:[]},
        requests:doc.requests, moderators:isAdmin?moderators(doc):[], actor:{role:actor.role,name:actor.username},
        revision,canUndo:isAdmin && revision===doc.folderUndo?.revision,
        analytics:isAdmin?await analyticsSummary(db):{}});
    }
    if (request.headers.has('x-catalog-revision') && request.headers.get('x-catalog-revision') !== await catalogRevision(doc))
      return fail('Library changed. Refresh before saving.',409);
    if (method === 'DELETE' && path === '/admin/requests') {
      const data = await body(request), ids = Array.isArray(data.ids) ? data.ids.map(id => clean(id, 80)).filter(Boolean) : [];
      if (!data.all && !ids.length) return fail('Select at least one message');
      doc.requests = data.all ? [] : doc.requests.filter(requestItem => !ids.includes(requestItem.id));
      doc.updatedAt = new Date().toISOString(); await persist(db, doc); return json({ requests: doc.requests });
    }
    if (method === 'GET' && path === '/admin/analytics') { if (!isAdmin) return fail('Admin permission required', 403); const period = new URL(request.url).searchParams.get('period') || 'day'; return json({ analytics: await analyticsSummary(db, ['day','week','month','year'].includes(period) ? period : 'day') }); }
    if (method === 'POST' && path === '/admin/layout') { if (!isAdmin) return fail('Admin permission required', 403); applyLayoutOrder(doc, (await body(request)).layout); doc.updatedAt = new Date().toISOString(); await persist(db, doc); return json({ layout: doc.layout, revision:await catalogRevision(doc) }); }
    if (method === 'POST' && path === '/admin/layout/spacers') {
      if (!isAdmin) return fail('Admin permission required', 403);
      const data = await body(request), os = clean(data.platform, 10).toLowerCase(), parentId = clean(data.categoryId, 80);
      if (!['mac','windows'].includes(os)) return fail('Choose Mac or Windows');
      const spacer = { type: 'spacer', id: crypto.randomUUID() };
      if (parentId) { const category = doc.layout[os].find(item => item.type === 'category' && item.id === parentId); if (!category) return fail('Category not found', 404); category.items.push(spacer); }
      else doc.layout[os].push(spacer);
      doc.updatedAt = new Date().toISOString(); await persist(db, doc); return json({ layout: doc.layout, revision:await catalogRevision(doc) });
    }
    if (method === 'DELETE' && path === '/admin/layout/spacers') {
      if (!isAdmin) return fail('Admin permission required', 403);
      const data = await body(request), os = clean(data.platform, 10).toLowerCase(), spacerId = clean(data.spacerId, 80);
      if (!['mac','windows'].includes(os) || !spacerId) return fail('Spacing item not found');
      doc.layout[os] = doc.layout[os].filter(item => item.id !== spacerId).map(item => item.type === 'category' ? { ...item, items: item.items.filter(child => child.id !== spacerId) } : item);
      doc.updatedAt = new Date().toISOString(); await persist(db, doc); return json({ layout: doc.layout, revision:await catalogRevision(doc) });
    }
    if (method === 'POST' && path === '/admin/layout/categories/rename') {
      if (!isAdmin) return fail('Admin permission required', 403);
      const data = await body(request), os = clean(data.platform, 10).toLowerCase(), categoryId = clean(data.categoryId, 80), nextName = clean(data.name, 80);
      if (!['mac', 'windows'].includes(os) || !categoryId || !nextName) return fail('Category name is required');
      const category = doc.layout[os].find(item => item.type === 'category' && item.id === categoryId);
      if (!category) return fail('Category not found', 404);
      if (doc.layout[os].some(item => item.type === 'category' && item.id !== categoryId && item.name.toLowerCase() === nextName.toLowerCase())) return fail('A category with this name already exists');
      const oldName = category.name;
      for (const plugin of doc.plugins || []) if (plugin.platforms?.[os]?.url && pluginCategory(plugin, os) === oldName) {
        plugin.platformCategories ??= {}; plugin.platformCategories[os] = nextName;
      }
      category.name = nextName; normalizeLayout(doc);
      doc.updatedAt = new Date().toISOString(); await persist(db, doc); return json({ plugins: doc.plugins, layout: doc.layout, revision:await catalogRevision(doc) });
    }
    if (method === 'POST' && path === '/admin/plugins') { const plugin = normalPlugin(await body(request)); doc.plugins.unshift(plugin); normalizeLayout(doc); doc.updatedAt = new Date().toISOString(); await persist(db, doc); return json({ plugin, layout: doc.layout,revision:await catalogRevision(doc) }, 201); }
    const pluginMatch = path.match(/^\/admin\/plugins\/([\w-]+)$/);
    if (pluginMatch && method === 'PUT') { const index = doc.plugins.findIndex(p => p.id === pluginMatch[1]); if (index < 0) return fail('Plugin not found', 404); doc.plugins[index] = normalPlugin(await body(request), doc.plugins[index]); normalizeLayout(doc); doc.updatedAt = new Date().toISOString(); await persist(db, doc); return json({ plugin: doc.plugins[index], layout: doc.layout,revision:await catalogRevision(doc) }); }
    if (pluginMatch && method === 'DELETE') { if (!isAdmin) return fail('Admin permission required', 403); doc.plugins = doc.plugins.filter(p => p.id !== pluginMatch[1]); normalizeLayout(doc); doc.updatedAt = new Date().toISOString(); await persist(db, doc); return json({ ok: true, layout: doc.layout }); }
    if (method === 'POST' && path === '/admin/emergency/toggle') { if (!isAdmin) return fail('Admin permission required', 403); doc.emergency.enabled = !!(await body(request)).enabled; doc.updatedAt = new Date().toISOString(); await persist(db, doc); return json({ emergency: doc.emergency }); }
    if (method === 'POST' && path === '/admin/emergency/plugins') {
      if (!isAdmin) return fail('Admin permission required', 403);
      const plugin = emergencyPlugin(await body(request)); doc.emergency.plugins.unshift(plugin); doc.updatedAt = new Date().toISOString(); await persist(db, doc); return json({ plugin }, 201);
    }
    const emergencyPluginMatch = path.match(/^\/admin\/emergency\/plugins\/([\w-]+)$/);
    if (emergencyPluginMatch && method === 'DELETE') {
      if (!isAdmin) return fail('Admin permission required', 403);
      doc.emergency.plugins = doc.emergency.plugins.filter(plugin => plugin.id !== emergencyPluginMatch[1]); doc.updatedAt = new Date().toISOString(); await persist(db, doc); return json({ ok: true });
    }
    if (method === 'POST' && path === '/admin/settings') { if (!isAdmin) return fail('Admin permission required', 403); const data = await body(request); doc.settings = { ...doc.settings, siteName: clean(data.siteName, 100) || 'VELO STAFF', discordUrl: validUrl(data.discordUrl || doc.settings.discordUrl), tagline: clean(data.tagline, 260), announcement: clean(data.announcement, 120) }; doc.updatedAt = new Date().toISOString(); await persist(db, doc); return json({ settings: doc.settings }); }
    if (method === 'POST' && path === '/admin/security/admin-password') {
      if (!isAdmin) return fail('Admin permission required', 403);
      const data = await body(request), password = String(data.password || '');
      if (password.length < 8) return fail('Admin password needs at least 8 characters');
      doc.adminAccount = { ...await passwordRecord(password), updatedAt: new Date().toISOString() }; doc.updatedAt = new Date().toISOString(); await persist(db, doc); return json({ ok: true });
    }
    if (method === 'POST' && path === '/admin/moderators') {
      if (!isAdmin) return fail('Admin permission required', 403);
      const data = await body(request), username = clean(data.username, 40), password = String(data.password || '');
      if (!/^[a-z0-9._-]{3,40}$/i.test(username) || username.toLowerCase() === 'admin') return fail('Use a unique moderator username (3–40 letters, numbers, . _ or -)');
      if (password.length < 8) return fail('Moderator password needs at least 8 characters');
      if ((doc.moderators || []).some(item => item.username.toLowerCase() === username.toLowerCase())) return fail('That moderator username already exists');
      doc.moderators.push({ id: crypto.randomUUID(), username, ...await passwordRecord(password), createdAt: new Date().toISOString() }); doc.updatedAt = new Date().toISOString(); await persist(db, doc); return json({ moderators: moderators(doc) });
    }
    const moderatorMatch = path.match(/^\/admin\/moderators\/([\w-]+)$/);
    if (moderatorMatch && method === 'PUT') {
      if (!isAdmin) return fail('Admin permission required', 403);
      const data = await body(request), password = String(data.password || ''), index = (doc.moderators || []).findIndex(item => item.id === moderatorMatch[1]);
      if (index < 0) return fail('Moderator not found', 404); if (password.length < 8) return fail('Moderator password needs at least 8 characters');
      doc.moderators[index] = { ...doc.moderators[index], ...await passwordRecord(password), updatedAt: new Date().toISOString() }; doc.sessions=doc.sessions.filter(s=>s.username!==doc.moderators[index].username); doc.updatedAt = new Date().toISOString(); await persist(db, doc); return json({ moderators: moderators(doc) });
    }
    if (moderatorMatch && method === 'DELETE') { if (!isAdmin) return fail('Admin permission required', 403); const removed=doc.moderators.find(item=>item.id===moderatorMatch[1]); doc.sessions=doc.sessions.filter(s=>s.username!==removed?.username); doc.moderators = doc.moderators.filter(item => item.id !== moderatorMatch[1]); doc.updatedAt = new Date().toISOString(); await persist(db, doc); return json({ ok: true }); }
    return fail('Route not found', 404);
  } catch (error) {
    if ([400,409].includes(error.status)) return fail(error.message,error.status);
    if (['Plugin name is required','At least one download link is required'].includes(error.message)) return fail(error.message);
    console.error(error.name); const message = String(error?.message || '');
    return json({ error: message.includes('VELO_DB') ? 'Database binding is not configured yet' : 'Database server error' }, 500);
  }
}
